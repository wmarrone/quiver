---
name: QVR-125 remaining IWMS writes
overview: Draft build plan for QVR-125 on feat/agent-operable-quiver. It widens QVR-124's create_iwms_record and update_iwms_record tools to the eight remaining IWMS resources and proposes a fix for each Round 1 blocker from Bob and Blackhat. Mark answered Q1: agents may write org_profile with all its fields. It's built last, with an agent PATCH refused when the profile doesn't exist or is deactivated.
todos:
  - id: write-plan-file
    content: Write .cursor/plans/qvr-125_iwms_remaining_writes.plan.md on feat/agent-operable-quiver (no new branch), following the QVR-124 plan layout
    status: pending
  - id: round1-section
    content: "Add the Round 1 section: the R3 vs D9 conflict, B1-125, BH125-2 probe, the org_profile conditions (B2-125/BH125-1), and Bob's and Blackhat's fold-ins"
    status: pending
  - id: decisions-build-order
    content: Add the decisions (schema spike, catalog, tools, allowlist and never-agent entries), the eight-step build order, and the test matrix with the new ACs
    status: pending
  - id: verify-cites
    content: Re-check every cited path and line against the base sha 1cc3dab0 before saving
    status: pending
isProject: false
---

# QVR-125 build plan (draft for Bob, Blackhat, and LeBron)

This file is the plan. It lives at `.cursor/plans/qvr-125_iwms_remaining_writes.plan.md` and follows the layout of [qvr-124_iwms_write_foundation.plan.md](.cursor/plans/qvr-124_iwms_write_foundation.plan.md).

## Branch

All work stays on `feat/agent-operable-quiver`, the QVR-25 rollup branch. No card branch gets created, even though Linear suggests `thomasobrien/qvr-125-...`. The plan file is committed on the rollup branch, and build commits land there too. Only Mark merges the rollup into `master`. The plan header says this, with the base sha (`1cc3dab0`, which includes all of QVR-124).

## Card state the plan records

- Card [QVR-125](https://linear.app/arrow-audiology/issue/QVR-125/agent-iwms-tools-35-create-and-update-for-the-remaining-iwms-records) is in Specifying Requirements. Bob's and Blackhat's Round 1 reviews are both "Changes needed". LeBron hasn't posted a ruling. Mark has answered Q1: agents may write `org_profile`, the same as the form. That includes legal names, tax ID, and entity structure. The plan records this as Mark's ruling. Thomas posts it on the card if Mark hasn't already.
- The plan proposes a resolution for each blocker. Every proposal is marked "proposed, pending LeBron's ruling", so the reviewers can accept or overrule it in one round.

## Round 1 and where it lands

- **Card R3 conflicts with QVR-124 D9.** The plan follows D9, which LeBron accepted and which says QVR-125 inherits it. The tools take no `practiceSlug`, never send `X-Org-Context`, and every write runs in the user's home org. The target practice comes only from `ownerPracticeSlug` (or `scope` for contracts and licenses) inside `data`, and the controller re-checks it. LeBron is asked to correct R3 on the card.
- **B1-125 and Blackhat fold-in 1 (the `.omit` problem).** R4 is restated as an outcome. The tool rejects raw `data` that contains an `operatingUnitSlug` key, on both location create and location patch, before any parsing. It then parses with the route schema unchanged. The route schema stays the only validator.
- **B1-125, the `tools/list` side.** This becomes D-schema (see Decisions), plus a new AC: `tools/list` returns 200 and lists all resources on both write tools.
- **BH125-2 (contacts and vendors have no cross-org check).** Under D9 an MCP write can only reach the home org, so the agent path can't target a member practice. The plan still adds the probe Blackhat asked for, before contacts and vendors are built. A portfolio `org_user` with a read edge, using the web session and `X-Org-Context=<member>`, tries to create a contact and a vendor.
  - If the probe write is denied, the result is recorded and the build continues.
  - If it succeeds, that's a QVR-35-class bug. Thomas files it, and `contact` and `vendor` are blocked on it.
- **B2-125 and BH125-1 (`org_profile` upserts).** Mark's Q1 ruling settles Blackhat's read-only challenge: agents may write `org_profile`. Blackhat's field exclusions are dropped, so every field in `patchOrgProfileRequestSchema` is writable, including `legalNames`, `taxId`, `entityStructure`, `ownerContactSlug`, and `primaryContactSlug`. The upsert gap is still real, so the plan keeps these conditions:
  - A composed `GET /api/org-profile` runs first. The write is refused when the profile is missing or deactivated, so an agent PATCH never creates or reactivates a profile. That keeps the card's "update only" and "no reactivation" scope true.
  - A profile could be deactivated between that read and the PATCH. The plan accepts this narrow window, because the PATCH still goes through the route's own gates and audit. Blackhat may push back on that.
  - The "before/after audit" claim is dropped. The audit stays `changed[]` field names only, as QVR-124 R6 requires. Storing values for tax ID edits would be new scope.
  - New AC: an agent PATCH against a missing or deactivated profile writes nothing, and no `ORG_OPERATIONAL_PROFILE_CREATED` row appears. Another AC shows that an agent edit to `taxId` writes `changed[]` with the field name only.
  - `org_profile` stays the last build step because it's the most sensitive resource. Nothing gates it anymore.
- **Bob's fold-in on AC2.** The denial matrix covers only the owner-resolved resources (`location`, `operating_unit`, `equipment`, `vendor_contract`, `ops_license`). `contact` and `vendor` get a separate "home org only" row.
- **Blackhat fold-ins 2 through 5.**
  - The tool descriptions say that `tagSlugs` and `hours` replace the whole set.
  - A test checks that an equipment `assignedToUserSlug` pointing at a user in another org returns 404.
  - Agent-written text stays plain text, with the existing attribution.
  - The tests assert `details.assistant` on both `LOCATION_UPDATED` and `scheduled_work.enqueue`.

## Decisions

- **D-schema (spike first).** The first commit tests `z.toJSONSchema(..., { io: 'input' })` against a discriminated union that includes the `z.preprocess`-wrapped schemas (locations, vendors, contacts, org profile). That's the same Zod 4.4.3 setup as the D8 spike in QVR-124.
  - If it renders, `data` in each branch of the union is the route schema.
  - If it throws, each branch advertises `data` as a strict JSON object and lists the field names in the description. `execute` then parses `data` with that catalog entry's route schema.
  - Either way, the per-tool try/catch in [mcpToolList.ts](apps/api/src/mcp/mcpToolList.ts) stays as a backstop, and the new AC proves that neither tool gets dropped.
- **D-catalog.** Widen `IwmsWriteResource` and `IWMS_WRITES` in [iwmsWriteCatalog.ts](apps/api/src/mcp/iwmsWriteCatalog.ts).
  - Each entry has `createPath?`, `patchPath`, `createSchema?`, `patchSchema`, an optional `preParse` guard (the location `operatingUnitSlug` reject), an optional `preCheck` (the `org_profile` existence read), and `targetPracticeSlug` extraction.
  - `org_profile` has no create, and its patch has no slug.
  - Replace the single `catalogEntry` shortcut with a discriminated union built from the catalog. Keep the catalog test that fails when a resource isn't accepted.
- **D-tools.** [createIwmsRecordTool.ts](apps/api/src/mcp/createIwmsRecordTool.ts) and [updateIwmsRecordTool.ts](apps/api/src/mcp/updateIwmsRecordTool.ts) dispatch through the catalog. `runIwmsWrite` in [iwmsWriteTool.ts](apps/api/src/mcp/iwmsWriteTool.ts) is reused without changing its order. The idempotency key stays create-only, and the idempotency row's `resource` field holds the new resource names. The descriptions name every resource, plus the replace-set fields.
- **D-allowlist.** Add exact entries to `ASSISTANT_BEARER_WRITE_ROUTES` in [assistantBearerWriteRoutes.ts](apps/api/src/mcp/assistantBearerWriteRoutes.ts):
  - `POST` and `PATCH` slug routes for `/api/locations`, `/api/operating-units`, `/api/contacts`, `/api/vendors`, `/api/equipment`, `/api/vendor-contracts`, and `/api/ops-licenses`.
  - `PATCH /api/org-profile` (no slug), added in step 7 only.
  - Add `/api/operating-units/:slug/members`, `/api/locations/import`, and `/api/equipment/import` to `ASSISTANT_NEVER_AGENT_ROUTES`. None of them overlaps an allowlist entry under the current prefix rule.
- **No change** to route gates, schemas in `@quiver/types`, controllers, or `resolveOpsWriteTarget`.

## Build order (commits on the rollup branch)

1. Schema spike, catalog generalization, union inputs, and the `tools/list` AC. No new resources are enabled yet.
2. The BH125-2 probe. Then `vendor`, then `contact`: home org only, with `assertUnrestrictedNonclinical` rejecting a unit-scoped user (AC3).
3. `equipment`, including the cross-org `assignedToUserSlug` 404 test.
4. `vendor_contract` and `ops_license`, covering the location, practice, and network scope tiers.
5. `location`: the `operatingUnitSlug` reject on create and patch, the replace semantics for hours and tags, and `scheduled_work.enqueue` attribution (AC5).
6. `operating_unit`: create and rename only. Members stay unreachable through MCP, and a direct Bearer call to them gets 401 (AC4).
7. `org_profile`: update only, with all fields writable (Mark's Q1 ruling), the pre-read that refuses a missing or deactivated profile, and the no-upsert and `changed[]` ACs.
8. Docs: [assistant-mcp-architecture.md](docs/assistant-mcp-architecture.md) and [assistant-mcp-operations.md](docs/assistant-mcp-operations.md) list each resource with its route and gate, followed by `pnpm updocs`. Add any new files to [assistantCoverageFiles.ts](apps/api/scripts/assistantCoverageFiles.ts).

## Tests

- Extend `tests/integration/assistant/assistantIwmsWriteMcp.test.ts` and `assistantIwmsWriteDenials.test.ts` with one shared fixture table across resources, as Bob suggested. Reuse the portfolio, holding, and Support Service fixtures from `apps/api/src/__tests__/{locations,operatingUnits,contacts,equipment,orgProfile,opsScope}/`.
- Per resource:
  - AC1: parity between MCP and the web session.
  - AC2: the owner-resolved denial matrix, or the home-org-only row for contacts and vendors.
  - AC7: refused when the write scope is missing or the kill switch is off.
  - Three audit rows that share one `mcpCallId`.
- Globally:
  - AC6: every IWMS `DELETE` route and `*/import` route is unreachable through MCP and through direct Bearer (401).
  - The new `tools/list` AC.
  - The org-profile no-upsert AC and the `taxId` `changed[]` AC.

## Out of scope

Deletes and deactivation (QVR-126), documents (QVR-127), bulk import, reactivation, operating-unit membership, a location's `operatingUnitSlug`, trimming tool results (QVR-154), and any change to route gates or schemas.
